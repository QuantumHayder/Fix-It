from behave import given, when, then
from playwright.sync_api import expect

@given('I am on the page')
def step_open_page(context):
    context.po.open()

@when("I click the 'Signup / Login' link")
def step_click_signup_login_link(context):
    context.po.signup_login_link.click()

@then("I should be redirected to the login page https://automationexercise.com/login and see the title 'Login / Register'.")
def step_verify_login_page(context):
    expect(context.page).to_have_url('https://automationexercise.com/login')
    expect(context.page).to_have_title('Login / Register')
