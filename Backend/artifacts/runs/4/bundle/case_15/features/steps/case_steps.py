from behave import given, when, then
from playwright.sync_api import expect

@given('I am on the page')
def step_open_page(context):
    context.po.open()

@when("I click the 'Products' link")
def step_click_products_link(context):
    context.po.products_link.click()

@then("I should be on the 'Products' page with the URL 'https://automationexercise.com/products'")
def step_verify_products_page(context):
    expect(context.page).to_have_url('https://automationexercise.com/products')
