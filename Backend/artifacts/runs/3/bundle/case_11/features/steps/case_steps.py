from behave import given, when, then
from playwright.sync_api import expect

@given('I am on the page')
def step_open_page(context):
    context.po.open()

@when("I click the 'Products' link")
def step_click_products_link(context):
    context.po.products_link.click()

@then("I should be redirected to the products page https://automationexercise.com/products and see the title 'Products'.")
def step_check_products_page_and_title(context):
    expect(context.page).to_have_url('https://automationexercise.com/products')
    expect(context.page).to_have_title('Products')
